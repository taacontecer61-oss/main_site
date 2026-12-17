/**
 * Ficheiro de arranque para a Hostinger (hPanel → Node.js → Application startup file).
 * Exige a pasta dist/ gerada por `npm run build` e Node.js 22.
 * Sem top-level await: o LiteSpeed faz require() e rejeita ESM com await no topo.
 */
import('./dist/index.js').catch((error) => {
  console.error(error)
  process.exit(1)
})
