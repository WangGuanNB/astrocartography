import { LandingPage, PricingPage, ShowcasePage, ConverterPage, ColorPage, AboutPage, ContactPage, CalculatorPage } from "@/types/pages/landing";
import type { HouseGuidePage } from "@/types/pages/house-guide";
import { replaceSocialMediaUrls } from "@/lib/utils";

export async function getLandingPage(locale: string): Promise<LandingPage> {
  const pageData = (await getPage("landing", locale)) as LandingPage;
  // 注入环境变量配置的社交媒体链接
  return replaceSocialMediaUrls(pageData);
}

export async function getPricingPage(locale: string): Promise<PricingPage> {
  return (await getPage("pricing", locale)) as PricingPage;
}

export async function getShowcasePage(locale: string): Promise<ShowcasePage> {
  return (await getPage("showcase", locale)) as ShowcasePage;
}

export async function getConverterPage(locale: string): Promise<ConverterPage> {
  return (await getPage("converter", locale)) as ConverterPage;
}

export async function getColorPage(locale: string): Promise<ColorPage> {
  return (await getPage("color", locale)) as ColorPage;
}

export async function getAboutPage(locale: string): Promise<AboutPage> {
  return (await getPage("about", locale)) as AboutPage;
}

export async function getContactPage(locale: string): Promise<ContactPage> {
  return (await getPage("contact", locale)) as ContactPage;
}

export async function getCalculatorPage(locale: string): Promise<CalculatorPage> {
  return (await getPage("astrocartography-calculator", locale)) as CalculatorPage;
}

// English-only page for now, but still routed under [locale].
export async function getBirthChartPage(locale: string): Promise<CalculatorPage> {
  return (await getPage("birth-chart", locale)) as CalculatorPage;
}

export async function getNatalChartPage(locale: string): Promise<CalculatorPage> {
  return (await getPage("natal-chart", locale)) as CalculatorPage;
}

export async function getRisingSignPage(locale: string): Promise<CalculatorPage> {
  return (await getPage("rising-sign-calculator", locale)) as CalculatorPage;
}

export async function getMidheavenCalculatorPage(locale: string): Promise<CalculatorPage> {
  return (await getPage("midheaven-calculator", locale)) as CalculatorPage;
}

export async function getZodiacCalculatorPage(locale: string): Promise<CalculatorPage> {
  return (await getPage("zodiac-calculator", locale)) as CalculatorPage;
}

export async function getTransitChartPage(locale: string): Promise<CalculatorPage> {
  return (await getPage("transit-chart-calculator", locale)) as CalculatorPage;
}

export async function getPlanetaryPositionsTodayPage(locale: string): Promise<CalculatorPage> {
  return (await getPage("planetary-positions-today", locale)) as CalculatorPage;
}

export async function getRelocationChartPage(locale: string): Promise<CalculatorPage> {
  return (await getPage("relocation-chart-calculator", locale)) as CalculatorPage;
}

export async function getSynastryChartPage(locale: string): Promise<CalculatorPage> {
  return (await getPage("synastry-chart-calculator", locale)) as CalculatorPage;
}

export async function getSolarReturnChartPage(locale: string): Promise<CalculatorPage> {
  return (await getPage("solar-return-chart-calculator", locale)) as CalculatorPage;
}

export async function getCompositeChartPage(locale: string): Promise<CalculatorPage> {
  return (await getPage("composite-chart-calculator", locale)) as CalculatorPage;
}

export async function getAstrocartographyLinesPage(locale: string): Promise<CalculatorPage> {
  return (await getPage("astrocartography-lines", locale)) as CalculatorPage;
}

export async function getAstrologyHousesPage(locale: string): Promise<CalculatorPage> {
  return (await getPage("astrology-houses", locale)) as CalculatorPage;
}

export async function getAstrologyHouses11thHousePage(locale: string): Promise<HouseGuidePage> {
  return (await getPage("astrology-houses-11th-house", locale)) as HouseGuidePage;
}

export async function getAstrologyHouses6thHousePage(locale: string): Promise<HouseGuidePage> {
  return (await getPage("astrology-houses-6th-house", locale)) as HouseGuidePage;
}

export async function getAstrocartographyWhereToLivePage(locale: string): Promise<CalculatorPage> {
  return (await getPage("astrocartography-where-to-live", locale)) as CalculatorPage;
}

export async function getLocationalAstrologyPage(locale: string): Promise<CalculatorPage> {
  return (await getPage("locational-astrology", locale)) as CalculatorPage;
}

export async function getSunLinePage(locale: string): Promise<CalculatorPage> {
  return (await getPage("sun-line-astrocartography", locale)) as CalculatorPage;
}

export async function getVenusLinePage(locale: string): Promise<CalculatorPage> {
  return (await getPage("venus-line-astrocartography", locale)) as CalculatorPage;
}

export async function getJupiterLinePage(locale: string): Promise<CalculatorPage> {
  return (await getPage("jupiter-line-astrocartography", locale)) as CalculatorPage;
}

export async function getMoonLinePage(locale: string): Promise<CalculatorPage> {
  return (await getPage("moon-line-astrocartography", locale)) as CalculatorPage;
}

export async function getMarsLinePage(locale: string): Promise<CalculatorPage> {
  return (await getPage("mars-line-astrocartography", locale)) as CalculatorPage;
}

export async function getSaturnLinePage(locale: string): Promise<CalculatorPage> {
  return (await getPage("saturn-line-astrocartography", locale)) as CalculatorPage;
}

export async function getMercuryLinePage(locale: string): Promise<CalculatorPage> {
  return (await getPage("mercury-line-astrocartography", locale)) as CalculatorPage;
}

export async function getUranusLinePage(locale: string): Promise<CalculatorPage> {
  return (await getPage("uranus-line-astrocartography", locale)) as CalculatorPage;
}

export async function getNeptuneLinePage(locale: string): Promise<CalculatorPage> {
  return (await getPage("neptune-line-astrocartography", locale)) as CalculatorPage;
}

export async function getPlutoLinePage(locale: string): Promise<CalculatorPage> {
  return (await getPage("pluto-line-astrocartography", locale)) as CalculatorPage;
}

export async function getAstroTravelPage(locale: string): Promise<CalculatorPage> {
  return (await getPage("astro-travel", locale)) as CalculatorPage;
}

export async function getHomeLinePage(locale: string): Promise<CalculatorPage> {
  return (await getPage("home-line-astrocartography", locale)) as CalculatorPage;
}

export async function getAstrocartographyReadingPage(locale: string): Promise<CalculatorPage> {
  return (await getPage("astrocartography-reading", locale)) as CalculatorPage;
}

export async function getPage(
  name: string,
  locale: string
): Promise<LandingPage | PricingPage | ShowcasePage | ConverterPage | ColorPage | AboutPage | ContactPage | CalculatorPage> {
  try {
    if (locale === "zh-CN") {
      locale = "zh";
    }

    // Normalize locale to lowercase
    const normalizedLocale = locale.toLowerCase();

    const result = await import(
      `@/i18n/pages/${name}/${normalizedLocale}.json`
    ).then((module) => module.default);
    return result;
  } catch (error) {
    console.warn(`Failed to load ${name}/${locale}.json, falling back to en.json`);

    return await import(`@/i18n/pages/${name}/en.json`).then(
      (module) => module.default
    );
  }
}
