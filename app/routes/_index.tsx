/**
 * Root Index - Redirect to dev login for easy access
 */
import { redirect } from "react-router";
import type { Route } from "./+types/_index";

export async function loader({ request }: Route.LoaderArgs) {
  // Redirect to dev-login for quick dashboard access
  return redirect("/dev-login");
}

export default function Index() {
  return null;
}
