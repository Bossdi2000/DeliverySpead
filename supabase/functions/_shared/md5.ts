import md5lib from "https://esm.sh/blueimp-md5@2.19.0";
export function md5(input: string): string {
  return md5lib(input);
}