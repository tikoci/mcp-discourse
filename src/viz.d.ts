// @viz-js/viz 3.0.1 (pinned to match forum.mikrotik.com) ships no type definitions.
// Only what src/diagram.ts uses.
declare module "@viz-js/viz" {
  export type RenderError = { level?: "error" | "warning"; message: string };
  export type RenderResult =
    | { status: "success"; output: string; errors: RenderError[] }
    | { status: "failure"; output: undefined; errors: RenderError[] };
  export type Viz = {
    graphvizVersion: string;
    render(src: string, options?: { format?: string; engine?: string }): RenderResult;
    renderString(src: string, options?: { format?: string; engine?: string }): string;
  };
  export function instance(): Promise<Viz>;
}
