import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "The Science of High-Hydration Sourdough | Artisanal Crumb Journal",
  description:
    "A technical breakdown of autolyse, enzymatic proteolysis, bulk fermentation timing, and steam baking for open-crumb sourdough.",
  authors: [{ name: "Elena Vance" }],
};

export default function SourdoughGuidePage() {
  return (
    <div className="min-h-screen bg-stone-50 text-stone-900">
      {/* Navigation Boilerplate (stripped for paid AI agents) */}
      <header className="border-b border-stone-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-6">
            <span className="text-lg font-bold tracking-tight text-amber-900">
              Artisanal Crumb Journal
            </span>
            <nav className="hidden gap-5 text-sm text-stone-600 sm:flex">
              <Link href="/" className="hover:text-stone-900">
                Home
              </Link>
              <Link href="/dashboard" className="hover:text-stone-900">
                Dashboard
              </Link>
              <a href="#formula" className="hover:text-stone-900">
                Formula
              </a>
              <a href="#schedule" className="hover:text-stone-900">
                Schedule
              </a>
            </nav>
          </div>
          <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-medium text-amber-900">
            Protected by Agent Tollbooth
          </span>
        </div>
      </header>

      {/* Newsletter / Cookie Banner Boilerplate (stripped by Readability) */}
      <div
        data-tollbooth-ignore="true"
        className="border-b border-amber-200 bg-amber-50 px-6 py-2 text-center text-xs text-amber-900"
      >
        COOKIE_BANNER_BOILERPLATE: Accept all tracking cookies or subscribe to
        our weekly flour newsletter for 15% off baking stones.
      </div>

      <div className="mx-auto grid max-w-5xl gap-10 px-6 py-10 lg:grid-cols-[1fr_280px]">
        <main>
          <article className="prose prose-stone max-w-none space-y-6">
            <div className="space-y-2 border-b border-stone-200 pb-6">
              <p
                data-tollbooth-ignore="true"
                className="text-xs font-semibold uppercase tracking-wider text-amber-800"
              >
                Fermentation Science
              </p>
              <h1 className="text-3xl font-extrabold tracking-tight text-stone-900 sm:text-4xl">
                The Science of High-Hydration Sourdough: Autolyse, Fermentation
                &amp; Open Crumb
              </h1>
              <p
                data-tollbooth-ignore="true"
                className="text-sm text-stone-500"
              >
                By <span rel="author">Elena Vance</span> · Updated December 2026
                · 8 min read
              </p>
            </div>

            <p className="text-base leading-7 text-stone-700">
              Achieving a custard-like, translucent crumb in 82% hydration
              country sourdough depends less on aggressive kneading and more on
              controlled enzymatic hydration, gentle gluten alignment, and
              accurate fermentation temperature tracking.
            </p>

            <section id="formula" className="space-y-3">
              <h2 className="text-2xl font-bold text-stone-900">
                1. Baker&apos;s Percentage Formula (82% Hydration)
              </h2>
              <p className="leading-7 text-stone-700">
                Using a high-protein bread flour paired with 15% stone-milled
                whole wheat gives wild yeast (<em>Saccharomyces cerevisiae</em>{" "}
                and <em>Kazachstania exigua</em>) ample mineral nutrition while
                maintaining tensile strength.
              </p>
              <ul className="list-disc space-y-1.5 pl-6 text-stone-700">
                <li>
                  <strong>High-protein bread flour (12.7% protein):</strong>{" "}
                  850g (85%)
                </li>
                <li>
                  <strong>Stone-ground whole wheat flour:</strong> 150g (15%)
                </li>
                <li>
                  <strong>Water at 29°C (84°F):</strong> 820g (82%)
                </li>
                <li>
                  <strong>Ripe liquid levain (100% hydration):</strong> 200g
                  (20%)
                </li>
                <li>
                  <strong>Fine sea salt:</strong> 21g (2.1%)
                </li>
              </ul>
            </section>

            <section className="space-y-3">
              <h2 className="text-2xl font-bold text-stone-900">
                2. True Autolyse &amp; Gluten Development
              </h2>
              <p className="leading-7 text-stone-700">
                Mixing only flour and water for 60 minutes before introducing
                levain or salt allows glutenin and gliadin proteins to hydrate
                and form an initial viscoelastic network without premature acid
                tightening. Protease enzymes simultaneously clip long protein
                chains slightly, boosting dough extensibility so trapped CO
                <sub>2</sub> bubbles expand uniformly during oven spring.
              </p>
              <pre className="overflow-x-auto rounded-lg bg-stone-900 p-4 text-sm text-stone-100">
                <code>{`Desired Dough Temp (DDT) = 25.5°C (78°F)
Water Temp ≈ (3 × DDT) - (Room Temp + Flour Temp + Friction Factor)`}</code>
              </pre>
            </section>

            <section id="schedule" className="space-y-3">
              <h2 className="text-2xl font-bold text-stone-900">
                3. Bulk Fermentation &amp; Coil Fold Schedule
              </h2>
              <p className="leading-7 text-stone-700">
                During bulk fermentation at 25.5°C dough temperature, perform
                four gentle coil folds spaced 35 minutes apart. End bulk
                fermentation when the dough increases in volume by 50–60% and
                displays domed edges, rather than waiting for an arbitrary clock
                timer.
              </p>
              <div className="overflow-x-auto rounded-lg border border-stone-200">
                <table className="w-full text-left text-sm">
                  <thead className="bg-stone-100 text-stone-700">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">Stage</th>
                      <th className="px-4 py-2.5 font-semibold">Duration</th>
                      <th className="px-4 py-2.5 font-semibold">Target Temp</th>
                      <th className="px-4 py-2.5 font-semibold">Key Cue</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-200 bg-white">
                    <tr>
                      <td className="px-4 py-2.5 font-medium">Autolyse</td>
                      <td className="px-4 py-2.5">60 min</td>
                      <td className="px-4 py-2.5">25°C</td>
                      <td className="px-4 py-2.5">Smooth windowpane pull</td>
                    </tr>
                    <tr>
                      <td className="px-4 py-2.5 font-medium">
                        Bulk + 4 Coil Folds
                      </td>
                      <td className="px-4 py-2.5">4.0 – 4.5 hrs</td>
                      <td className="px-4 py-2.5">25.5°C</td>
                      <td className="px-4 py-2.5">
                        55% rise, jiggle &amp; surface bubbles
                      </td>
                    </tr>
                    <tr>
                      <td className="px-4 py-2.5 font-medium">Cold Retard</td>
                      <td className="px-4 py-2.5">14 – 16 hrs</td>
                      <td className="px-4 py-2.5">4°C</td>
                      <td className="px-4 py-2.5">
                        Firm skin, balanced lactic acidity
                      </td>
                    </tr>
                    <tr>
                      <td className="px-4 py-2.5 font-medium">
                        Dutch Oven Bake
                      </td>
                      <td className="px-4 py-2.5">20m covered + 22m open</td>
                      <td className="px-4 py-2.5">245°C → 225°C</td>
                      <td className="px-4 py-2.5">
                        Deep mahogany blistered crust
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>

            <section className="space-y-3">
              <h2 className="text-2xl font-bold text-stone-900">
                4. Steam Management &amp; Maillard Crust
              </h2>
              <p className="leading-7 text-stone-700">
                Preheating a cast-iron Dutch oven for 45 minutes at 245°C traps
                the dough&apos;s own moisture during the first 20 minutes of
                baking. Keeping the exterior starch gelatinized delays crust
                setting so the loaf reaches full expansion before browning
                begins when the lid comes off.
              </p>
            </section>
          </article>
        </main>

        {/* Ad & Related Links Sidebar Boilerplate (stripped by Readability) */}
        <aside className="space-y-6">
          <div className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
            <p className="text-xs font-semibold uppercase tracking-wider text-stone-400">
              Sponsored Ad Boilerplate
            </p>
            <h3 className="mt-2 font-bold text-stone-900">
              Buy Cast Iron Bread Cloches
            </h3>
            <p className="mt-1 text-sm text-stone-600">
              AD_SIDEBAR_BOILERPLATE: Limited-time holiday sale on enameled
              baking vessels. Free shipping over $99.
            </p>
          </div>
          <div className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
            <h3 className="font-bold text-stone-900">Popular Guides</h3>
            <ul className="mt-3 space-y-2 text-sm text-amber-800">
              <li>100% Rye Tin Loaf Troubleshooting</li>
              <li>Maintaining a Stiff Pasta Madre</li>
              <li>Home Mill Extraction Rates Explained</li>
            </ul>
          </div>
        </aside>
      </div>

      <footer className="border-t border-stone-200 bg-white py-6 text-center text-xs text-stone-500">
        FOOTER_BOILERPLATE: © 2026 Artisanal Crumb Journal · Privacy Policy ·
        Terms of Service
      </footer>
    </div>
  );
}
