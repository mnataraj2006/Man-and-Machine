# Cache Key & Tenant Isolation

Format: `gymos:{env}:{schemaVersion}:{tenantId}:{branchScope}:{resource}:{sha256_16}`. Canonicalized query parameters prevent duplicate keys; tenant/branch IDs come strictly from server-authorized context.
