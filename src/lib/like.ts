/** Escapa metacaracteres de LIKE para o padrão ser tratado como texto literal. */
export function likePattern(value: string) {
  return `%${value.replace(/[\\%_]/g, (char) => `\\${char}`)}%`
}
