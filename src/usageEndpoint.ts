const endpoint = import.meta.env.VITE_CHUCHOTRIZ_ANALYTICS_ENDPOINT;

function validatedEndpoint(value: string | undefined) {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password && !url.search && !url.hash && url.pathname === "/usage") {
      return url.href;
    }
  } catch { /* The build without a valid endpoint stays inactive. */ }
  return undefined;
}

export const usageEndpoint = validatedEndpoint(endpoint);
