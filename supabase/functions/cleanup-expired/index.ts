// Supabase Edge Function: cleanup-expired
// Deletes expired uploaded files via the Supabase Storage API first,
// then deletes their database records only after storage cleanup succeeds.

interface ExpiredRow {
  id: string;
  content_type: "text" | "image" | "file";
  storage_path: string | null;
  original_filename: string | null;
  mime_type: string | null;
  expires_at: string;
}

const BUCKET_NAME = "clipboard-files";
const BUNDLE_MANIFEST_FILENAME = "__sode_bundle__.json";
const BUNDLE_MANIFEST_MIME = "application/vnd.sode-bundle+json";
const PROTECTED_ENVELOPE_FILENAME = "__sode_protected__.json";
const PROTECTED_ENVELOPE_MIME = "application/vnd.sode-protected+json";

Deno.serve(async () => {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  if (!supabaseUrl || !serviceRoleKey) {
    return new Response(
      JSON.stringify({ ok: false, error: "Missing Supabase function environment." }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }

  const nowIso = new Date().toISOString();
  const headers = {
    apikey: serviceRoleKey,
    Authorization: `Bearer ${serviceRoleKey}`,
    "Content-Type": "application/json",
  };

  const queryUrl = new URL(`${supabaseUrl}/rest/v1/clipboard_items`);
  queryUrl.searchParams.set("expires_at", `lte.${nowIso}`);
  queryUrl.searchParams.set("select", "id,content_type,storage_path,original_filename,mime_type,expires_at");
  queryUrl.searchParams.set("order", "expires_at.asc");
  queryUrl.searchParams.set("limit", "100");

  const listRes = await fetch(queryUrl.toString(), { headers });
  if (!listRes.ok) {
    return new Response(
      JSON.stringify({ ok: false, error: `Query failed (${listRes.status})` }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }

  const rows = (await listRes.json()) as ExpiredRow[];
  let cleaned = 0;
  let failed = 0;

  for (const row of rows) {
    if (new Date(row.expires_at).getTime() > Date.now()) {
      continue;
    }

    if (row.content_type !== "text" && row.storage_path) {
      if (
        row.original_filename === PROTECTED_ENVELOPE_FILENAME &&
        row.mime_type === PROTECTED_ENVELOPE_MIME
      ) {
        const envRes = await fetch(
          `${supabaseUrl}/storage/v1/object/${BUCKET_NAME}/${row.storage_path}`,
          {
            method: "GET",
            headers: {
              apikey: serviceRoleKey,
              Authorization: `Bearer ${serviceRoleKey}`,
            },
          }
        );
        if (envRes.ok) {
          const envelope = (await envRes.json()) as {
            payload?:
              | { kind?: "text" }
              | { kind?: "file"; storagePath?: string }
              | { kind?: "bundle"; manifest?: { items?: Array<{ storagePath?: string }> } };
          };
          const paths: string[] = [];
          if (envelope.payload?.kind === "file" && "storagePath" in envelope.payload && envelope.payload.storagePath) {
            paths.push(envelope.payload.storagePath);
          } else if (envelope.payload?.kind === "bundle" && "manifest" in envelope.payload) {
            for (const item of envelope.payload.manifest?.items ?? []) {
              if (item.storagePath) paths.push(item.storagePath);
            }
          }
          let childFailed = false;
          for (const childPath of paths) {
            const childDel = await fetch(
              `${supabaseUrl}/storage/v1/object/${BUCKET_NAME}/${childPath}`,
              {
                method: "DELETE",
                headers: {
                  apikey: serviceRoleKey,
                  Authorization: `Bearer ${serviceRoleKey}`,
                },
              }
            );
            if (!childDel.ok && childDel.status !== 404) {
              childFailed = true;
              break;
            }
          }
          if (childFailed) {
            failed += 1;
            continue;
          }
        }
      } else if (
        row.original_filename === BUNDLE_MANIFEST_FILENAME &&
        row.mime_type === BUNDLE_MANIFEST_MIME
      ) {
        const manifestRes = await fetch(
          `${supabaseUrl}/storage/v1/object/${BUCKET_NAME}/${row.storage_path}`,
          {
            method: "GET",
            headers: {
              apikey: serviceRoleKey,
              Authorization: `Bearer ${serviceRoleKey}`,
            },
          }
        );
        if (manifestRes.ok) {
          const manifest = (await manifestRes.json()) as {
            items?: Array<{ storagePath?: string }>;
          };
          let childFailed = false;
          for (const item of manifest.items ?? []) {
            if (!item.storagePath) continue;
            const childDel = await fetch(
              `${supabaseUrl}/storage/v1/object/${BUCKET_NAME}/${item.storagePath}`,
              {
                method: "DELETE",
                headers: {
                  apikey: serviceRoleKey,
                  Authorization: `Bearer ${serviceRoleKey}`,
                },
              }
            );
            if (!childDel.ok && childDel.status !== 404) {
              childFailed = true;
              break;
            }
          }
          if (childFailed) {
            failed += 1;
            continue;
          }
        }
      }

      const storageRes = await fetch(
        `${supabaseUrl}/storage/v1/object/${BUCKET_NAME}/${row.storage_path}`,
        {
          method: "DELETE",
          headers: {
            apikey: serviceRoleKey,
            Authorization: `Bearer ${serviceRoleKey}`,
          },
        }
      );
      if (!storageRes.ok && storageRes.status !== 404) {
        failed += 1;
        continue;
      }
    }

    const delUrl = new URL(`${supabaseUrl}/rest/v1/clipboard_items`);
    delUrl.searchParams.set("id", `eq.${row.id}`);
    delUrl.searchParams.set("expires_at", `lte.${nowIso}`);

    const delRes = await fetch(delUrl.toString(), {
      method: "DELETE",
      headers,
    });

    if (!delRes.ok) {
      failed += 1;
      continue;
    }

    cleaned += 1;
  }

  return new Response(
    JSON.stringify({
      ok: failed === 0,
      checked: rows.length,
      cleaned,
      failed,
    }),
    {
      status: failed === 0 ? 200 : 207,
      headers: { "Content-Type": "application/json" },
    }
  );
});
