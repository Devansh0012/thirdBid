export async function register() {
  if (process.env.NEXT_RUNTIME==="nodejs") {
    const {startupEnvironment}=await import("./server/env");
    startupEnvironment();
  }
}
