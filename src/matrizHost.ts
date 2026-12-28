const xomsHost = /^(?:.+\.)?xoms\.com\.ar$/;
export const cocosMatrizOrigin = "https://matriz.cocos.xoms.com.ar";
export const inflationPermissionPage = "index.html?inflation-sources=1";
export const inflationPermissionGranted = "inflation:permission-granted";

export function isMatrizHost(hostname: string) {
  return xomsHost.test(hostname) ||
    hostname === "remarkets.matriz.com.ar" ||
    hostname === "matriz.maxcapital.matrizoms.com.ar" ||
    hostname === "127.0.0.1";
}
