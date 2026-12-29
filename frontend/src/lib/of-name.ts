/** Élide « de » devant un prénom : « d'Ana », « de Ben ». */
export function ofName(name: string): string {
  // Sans les accents, « É » se lit comme « E ».
  return /^[aeiouh]/i.test(name.normalize('NFD')) ? `d'${name}` : `de ${name}`;
}
