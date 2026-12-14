declare namespace Deno {
  interface Env {
    get(name: string): string | undefined;
  }

  const env: Env;
  function readTextFile(path: URL): Promise<string>;
  function serve(
    handler: (request: Request) => Response | Promise<Response>,
  ): void;
  function test(name: string, fn: () => void | Promise<void>): void;
}
