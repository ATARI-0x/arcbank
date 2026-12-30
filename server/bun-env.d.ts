/** Minimal typings for the part of the Bun runtime the backend uses (full @types/bun clashes with the browser fetch typings). */
declare const Bun: {
  serve(options: {
    port: number
    fetch(req: Request, server: { requestIP(req: Request): { address: string } | null }): Response | Promise<Response>
  }): { port: number }
}
