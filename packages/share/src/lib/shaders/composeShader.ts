// Replaces /*__CHUNK_NAME__*/ placeholders in raw GLSL templates.
export function composeShader(
  source: string,
  chunks: Readonly<Record<string, string>>,
): string {
  return source.replace(
    /\/\*__([A-Z0-9_]+)__\*\//g,
    (_marker, name: string) => {
      const chunk = chunks[name]
      if (chunk === undefined) throw new Error(`Missing shader chunk: ${name}`)
      return chunk
    },
  )
}
