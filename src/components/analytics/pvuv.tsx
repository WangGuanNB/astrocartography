import Script from "next/script";

const DEFAULT_PVUV_SITE_ID = "JrB8gfPp";
const DEFAULT_PVUV_API = "https://in.pvuv.ai";

export default function PvuvAnalytics() {
  const siteId = process.env.NEXT_PUBLIC_PVUV_SITE_ID || DEFAULT_PVUV_SITE_ID;
  const apiUrl = process.env.NEXT_PUBLIC_PVUV_API_URL || DEFAULT_PVUV_API;

  if (!siteId || siteId === "false") {
    return null;
  }

  return (
    <Script
      id="pvuv-analytics"
      src="https://www.pvuv.ai/f.js"
      data-site={siteId}
      data-api={apiUrl}
      strategy="afterInteractive"
    />
  );
}
