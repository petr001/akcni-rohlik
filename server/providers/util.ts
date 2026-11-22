/** Pořadí „v regálu“: lexikograficky podle cesty ve stromu kategorií (indexy předků; předek před potomky). */
export const cmpPath = (a: number[], b: number[]) => {
  for (let k = 0; k < Math.min(a.length, b.length); k++) if (a[k] !== b[k]) return a[k] - b[k]
  return a.length - b.length
}
