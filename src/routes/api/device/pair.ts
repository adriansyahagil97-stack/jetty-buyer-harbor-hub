import { createFileRoute } from "@tanstack/react-router";

import { handlePair, rpcFromEnv } from "@/lib/device/ingest-server";

// Android receiver (Stage 0, test devices only): see src/lib/device/ingest-server.ts and migration 0007.
export const Route = createFileRoute("/api/device/pair")({
  server: {
    handlers: {
      POST: ({ request }) => handlePair(request, rpcFromEnv(process.env)),
    },
  },
});
