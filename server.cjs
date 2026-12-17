/**
 * Arranque para a Hostinger. O LiteSpeed (lsnode.js) faz require() deste ficheiro.
 * O servidor é ESM, por isso entra por import() dinâmico, sem top-level await.
 */
import('./dist/index.js').catch((error) => {
  console.error(error)
  process.exit(1)
})
