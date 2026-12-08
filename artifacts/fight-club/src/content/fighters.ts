/**
 * Fighter-card flavor: optional nickname and one sourced myth per animal.
 * Pure content. It never feeds the engine or the narrator, and never changes
 * traits.json values or tiers. Copy rules: docs/VOICE.md.
 */
export type FighterMyth = { claim: string; finding: string; citation: string };
export type FighterContent = { nickname?: string; myth?: FighterMyth };

/** Keyed by exact `Animal.name`. An animal with no entry shows no nickname and no myth. */
export const FIGHTER_CONTENT: Readonly<Record<string, FighterContent>> = {
  Lion: {
    myth: {
      claim: "A lion bites with 5,500 N.",
      finding: "No peer-reviewed source backs it. It is likely a press figure for one large skull's back tooth, not a canine. The canine estimate used here is 1,315 N.",
      citation: "Christiansen & Wroe (2007), Ecology 88(2):347-358, Table 1; Wroe et al. (2008), J. Zool. 276:336-342.",
    },
  },
  Hippopotamus: {
    myth: {
      claim: "A hippo bites with 1,800 psi.",
      finding: "The figure came from a TV segment and was repeated without a new measurement, so the hippo's bite has no reliable source here.",
      citation: "Animosity source audit (2026), SOURCES.md, hippo bite caveat.",
    },
  },
  "Saltwater crocodile": {
    myth: {
      claim: "A saltwater croc bites with 3,700 psi.",
      finding: "The measured figure is a force, not a pressure. The strongest bite measured on a living crocodilian is the 16,414 N used here.",
      citation: "Erickson et al. (2012), PLoS ONE 7:e31781: https://doi.org/10.1371/journal.pone.0031781",
    },
  },
  "Grizzly bear": {
    myth: {
      claim: "A grizzly bites with 975 psi.",
      finding: "We found no peer-reviewed measurement of that figure. The canine estimate used here is 1,410 N.",
      citation: "Christiansen & Wroe (2007), Ecology 88(2):347-358, Table 1.",
    },
  },
  Tiger: {
    myth: {
      claim: "A tiger beats a bear every time.",
      finding: "In records from one Russian reserve, bears took over tiger kills, and in some cases drove the tiger off. These are real encounters, so they are outcome data, not a prediction for this matchup.",
      citation: "Seryodkin, Miquelle et al., WCS publication PUB15720 (2015) and Biology Bulletin (2018), as summarized in SOURCES.md.",
    },
  },
  Gorilla: {
    nickname: "The Silverback",
    myth: {
      claim: "A gorilla bites with 1,300 psi.",
      finding: "We found no peer-reviewed measurement of that figure. The modeled molar estimate used here is 4,067 N.",
      citation: "Eng et al. (2013), Am. J. Phys. Anthropol. 151(4):544-557, Table 4.",
    },
  },
  "Great white shark": {
    nickname: "White Pointer",
    myth: {
      claim: "A great white bites with 4,000 psi.",
      finding: "The model estimate behind it is a force for a very large shark, not a pressure. No live shark has been measured, so no bite value is scored here.",
      citation: "Wroe et al. (2008), J. Zool. 276:336-342, https://doi.org/10.1111/j.1469-7998.2008.00494.x",
    },
  },
  "Polar bear": {
    myth: {
      claim: "Polar bear hairs are hollow fiber optics that funnel sunlight to the skin.",
      finding: "Measured on real hairs, light fades out almost completely within a short stretch of the hair. They do not carry it to the skin.",
      citation: "Koon (1998), Applied Optics 37:3198-3200, https://doi.org/10.1364/AO.37.003198",
    },
  },
  "African bush elephant": {
    myth: {
      claim: "Elephants can't swim.",
      finding: "They swim, breathing through the trunk like a snorkel. West (2002) links their unusual chest anatomy to that habit.",
      citation: "West (2002), News in Physiological Sciences 17:47-50.",
    },
  },
  "Komodo dragon": {
    myth: {
      claim: "A Komodo dragon kills with a mouth full of deadly bacteria.",
      finding: "The jaws carry venom glands. The venom prevents clotting and drops blood pressure, and the bacteria idea is not supported. Venom is not scored here.",
      citation: "Fry et al. (2009), PNAS 106:8969-8974, https://doi.org/10.1073/pnas.0810883106",
    },
  },
};
