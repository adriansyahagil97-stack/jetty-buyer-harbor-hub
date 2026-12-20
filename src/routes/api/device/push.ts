import { createFileRoute } from "@tanstack/react-router";

import { handlePush, methodNotAllowed, rpcFromRuntime } from "@/lib/device/ingest-server";

// Android receiver (Stage 0, test devices only): see src/lib/device/ingest-server.ts and migration 0007.
export const Route = createFileRoute("/api/device/push")({
  server: {
    handlers: {
      POST: ({ request }) => handlePush(request, rpcFromRuntime()),
      GET: () => methodNotAllowed(),
      PUT: () => methodNotAllowed(),
      PATCH: () => methodNotAllowed(),
      DELETE: () => methodNotAllowed(),
    },
  },
});
