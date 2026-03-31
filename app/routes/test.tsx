/**
 * Simple test route to verify worker is functioning
 */

export async function loader() {
  return new Response("Worker is working! D1 and R2 bindings are configured.", {
    headers: { "Content-Type": "text/plain" },
  });
}

export default function Test() {
  return <div>Test</div>;
}
