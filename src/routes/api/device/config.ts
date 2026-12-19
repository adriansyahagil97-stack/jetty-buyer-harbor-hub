import { createFileRoute } from "@tanstack/react-router";

import { handleConfig, rpcFromEnv } from "@/lib/device/ingest-server";

// Android receiver (Stage 0, test devices only): see src/lib/device/ingest-server.ts and migration 0007.
export const Route = createFileRoute("/api/device/config")({
  server: {
    handlers: {
      POST: ({ request }) => handleConfig(request, rpcFromEnv(process.env)),
    },
  },
});
