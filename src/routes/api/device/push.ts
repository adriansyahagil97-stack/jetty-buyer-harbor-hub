import { createFileRoute } from "@tanstack/react-router";

import { handlePush, rpcFromEnv } from "@/lib/device/ingest-server";

// Android receiver (Stage 0, test devices only): see src/lib/device/ingest-server.ts and migration 0007.
export const Route = createFileRoute("/api/device/push")({
  server: {
    handlers: {
      POST: ({ request }) => handlePush(request, rpcFromEnv(process.env)),
    },
  },
});
