const xomsHost = /^(?:.+\.)?xoms\.com\.ar$/;
export const COCOS_MATRIZ_ORIGIN = "https://matriz.cocos.xoms.com.ar";

export function isMatrizHost(hostname: string) {
  return xomsHost.test(hostname) ||
    hostname === "remarkets.matriz.com.ar" ||
    hostname === "matriz.maxcapital.matrizoms.com.ar" ||
    hostname === "127.0.0.1";
}
