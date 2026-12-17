import { createFileRoute, redirect } from "@tanstack/react-router";

// JETTYFLOW has no public pages: the home address opens the app, and the gate sends
// signed-out visitors to the sign-in page.
export const Route = createFileRoute("/")({
  beforeLoad: () => {
    throw redirect({ to: "/dashboard" });
  },
});
