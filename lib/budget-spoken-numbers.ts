// Solo grupos completos con unidad monetaria. Una pieza o un código no son importes.
const units = "cero uno dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince dieciseis diecisiete dieciocho diecinueve veinte veintiuno veintidos veintitres veinticuatro veinticinco veintiseis veintisiete veintiocho veintinueve".split(" ");
const tens = "treinta cuarenta cincuenta sesenta setenta ochenta noventa".split(" ");
const hundreds = "ciento doscientos trescientos cuatrocientos quinientos seiscientos setecientos ochocientos novecientos".split(" ");
const tokens = [...units,...tens,...hundreds,"cien","un","veintiun","y"];
const expression = new RegExp("\\b((?:(?:"+tokens.join("|")+")\\s+){1,6})(mil|lucas?|millones|millon)\\b","g");

function numberGroup(words: string[]) {
  const h = hundreds.indexOf(words[0])+1;
  if (words[0] === "cien" && words.length === 1) return 100;
  if (h) words.shift();
  if (!words.length) return h > 1 ? h*100 : null;
  const t = tens.indexOf(words[0])+3;
  if (t >= 3) {
    if (words.length === 1) return h*100+t*10;
    if (words.length !== 3 || words[1] !== "y") return null;
    const u = units.indexOf(words[2]);
    return u > 0 && u < 10 ? h*100+t*10+u : null;
  }
  const n = units.indexOf(words[0]);
  return words.length === 1 && n > 0 ? h*100+n : null;
}

export function normalizeSpokenThousands(text: string) {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase()
    .replace(/\b(un|veintiun)\b(?=\s+(?:mil|lucas?)\b)/g,"$1o")
    .replace(expression,(raw,group:string,unit:string)=>{
      const words=group.trim().split(/\s+/);
      const prefix=words[0]==="y" ? "y " : "";
      if(prefix)words.shift();
      const number=numberGroup(words);
      return number===null ? raw : prefix+number+" "+unit;
    })
    .replace(/\b(millones|millon) y (?=\d+ mil\b)/g,"$1 ");
}
