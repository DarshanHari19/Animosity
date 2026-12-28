# Animosity: Data Sources

How Animosity decides what counts as a fact. Every trait in `traits.json` carries a source tier, and the engine's confidence drops when key numbers come from lower tiers.

## Source tiers

| Tier | What it means | Engine treatment |
|---|---|---|
| 1 | Measured on real animals, peer-reviewed | Full weight |
| 2 | Modeled or estimated in peer-reviewed research | Full weight, lowers confidence slightly |
| 3 | Reference summary (Wikipedia, ADW), not yet traced to a paper | Lowers confidence; replace when possible |
| null | No reliable source found | Trait ignored; confidence drops; shown as "unknown" |

Never used as a source: YouTube compilations, fight forums, "who would win" wikis, AI model knowledge. Those are where the misconceptions come from.

## Tier 1: measured

**Erickson et al. (2012), crocodilian bite force.** PLoS ONE 7(3): e31781. doi:10.1371/journal.pone.0031781
- Directly measured adult bite forces in all 23 living crocodilian species (83 animals, force meter between the back teeth).
- Top value: a roughly 17-foot saltwater crocodile at about 16,400 N (about 3,700 pounds of force). Highest bite force ever directly measured in a living animal.
- Finding worth using in the engine: body size explains nearly all the variation in crocodilian bite force.

**PanTHERIA (Jones et al. 2009), mammal traits.** Ecology 90:2648. doi:10.1890/08-1494.1
- Species-level data set for all known extant mammals, compiled from the literature: body mass, head-body length, diet, activity cycle, habitat layer, and more.
- Use for: mass and length of mammals. Mammals only (no sharks or crocodiles).

**AnimalTraits (Herberstein et al. 2022), body mass.** Scientific Data. doi:10.1038/s41597-022-01364-9. Site: animaltraits.org
- Curated body mass (plus metabolic rate and brain size) for about 2,000 terrestrial species, each value traced to its original publication with sample sizes.
- Use for: body mass where a sourced, raw measurement matters. Terrestrial only.

**Seryodkin, Miquelle et al., tiger and bear interactions.** Studies from the Sikhote-Alin Reserve, Russian Far East, 1992 to 2013 (WCS publications PUB15720, 2015, and PUB24505, Biology Bulletin 2018).
- Bears used 62 of 353 tiger kills found in the non-denning season; in at least 8 cases bears displaced tigers from a kill. 44 recorded tiger and bear encounters.
- Why it matters: this is outcome data, not stats. Real encounter records beat trait math and should override it when they exist.

## Tier 2: modeled or estimated

**Wroe et al. (2008), great white shark bite force.** Journal of Zoology 276(4): 336 to 342. doi:10.1111/j.1469-7998.2008.00494.x
- Finite element model of a CT-scanned 2.4 m male shark's skull, scaled up. Roughly 0.3 tonnes of force for a 2.5 m, 240 kg shark; up to about 1.8 tonnes (about 18,000 N) for the largest animals around 6.5 m.
- Not measured in a live shark. Flag as modeled. Size matters a lot here, so match the estimate to the profile's length.

**Wroe, McHenry & Thomason (2005), "Bite club."** Proceedings of the Royal Society B. doi:10.1098/rspb.2004.2986
- First predictions of bite force across many living and fossil mammalian predators, plus the bite force quotient (bite force adjusted for body mass).
- Use for: mammal predator bite forces (lion, big cats, bears). Pair with Christiansen & Wroe (2007), Ecology, which expanded the sample.

**Hirt et al. (2017), top speed from body mass.** Nature Ecology & Evolution 1: 1116 to 1122. doi:10.1038/s41559-017-0241-4
- Model predicting maximum speed from body mass alone, tested on 474 species; the authors report close to 90 percent accuracy.
- Use for: a fallback speed when no measured value exists, and a sanity check on popular speed claims.

## Tier 3: reference summaries

**Animal Diversity Web (University of Michigan).** animaldiversity.org
- Species accounts covering behavior, hunting style, habitat, and natural history.
- Caution: accounts are written by students and reviewed by instructors; ADW itself says it cannot guarantee their accuracy. Use for behavior and temperament, then trace anything important to a paper.

**Wikipedia.** Use only as a pointer to the cited paper. Cite the paper, not the article.

## Known problem numbers

These circulate widely online and should not be treated as facts:

- **Lion 5500 N:** no peer-reviewed source; likely a press figure for one large skull's carnassial (5612 N, Wroe 2008).

- **"psi" bite forces.** Most viral bite force figures are labeled psi (pressure) when they are really pounds of force. The croc's famous 3,700 is pounds of force, not psi. Animosity stores bite force in newtons.
- **Great white "4,000 psi."** This is the modeled estimate for a 6.5 m shark, mislabeled as psi. It does not apply to an average adult.
- **Gorilla "1,300 psi" and grizzly "975 psi."** No peer-reviewed measurement found yet. Treated as unknown until sourced.
- **Crocodile land speed.** Short bursts only; sustained speed on land is much lower.

## Open items

- [x] Lion and grizzly canine estimates sourced to Christiansen & Wroe (2007), Table 1; original unsupported lion 5500 N retired.
- [ ] Interpolate a great white estimate for a 3.8 m male from Wroe et al. 2008
- [x] Replace the seven starter masses with the approved primary-source/estimated source upgrade below.
- [ ] Replace remaining Wikipedia length values with sourced values.
- [ ] Find fighting style and temperament references for each animal
- [ ] Verify functions_in (land, shallow_water, deep_water) for each animal; define "shallow water"
- [ ] Find sourced hide thickness and canine or tooth length values before any defense rule

## Approved mass and bite source upgrade — Oct 23, 2026

All specimen/population caveats and review instructions are stored in the
internal `note` field; public `citation` fields contain attribution only.

| Animal | Mass (kg) | Tier | Source |
|---|---:|---:|---|
| Lion | 188 | 1 | Haas, Hayssen & Krausman (2005), *Mammalian Species* 762, citing Smuts, Robinson & Whyte (1980), *J. Zool.* 190:365–373 |
| Grizzly bear | 192 | 1 | Blanchard (1987), *Ursus* 7:99–107 |
| Saltwater crocodile | 408 | 2 | Seebacher, Grigg & Beard (1999), *J. Exp. Biol.* 202:77–86, Table 1 |
| Gorilla | 168 | 1 | Emery Thompson & Sabbi (2024), *Evolutionary Demography of the Great Apes*, Table 2 |
| Hippopotamus | 1354 | 1 | Meireles et al. (2025), *J. Zoo Aquar. Res.* 13(2):108–116, Table 2 |
| Great white shark | 548 | 2 | Animosity, **calculated from** Kohler, Casey & Turner (1996), NOAA Tech. Memo. NMFS-NE-110, Tables 1 and 3 |
| Rhinoceros | 2012 | 1 | Garand et al. (2025), *Zoo Biology*, Table 3 |

| Animal | Bite force (N) | Tier | Bite point | Source |
|---|---:|---:|---|---|
| Lion | 1315 | 2 | canine | Christiansen & Wroe (2007), *Ecology* 88(2):347–358, Table 1 |
| Grizzly bear | 1410 | 2 | canine | Christiansen & Wroe (2007), *Ecology* 88(2):347–358, Table 1 |
| Saltwater crocodile | 16414 | 1 | molariform | Erickson et al. (2012), *PLoS ONE* 7:e31781 |
| Gorilla | 4067 | 2 | molar | Eng et al. (2013), *Am. J. Phys. Anthropol.*, Table 4 |
| Great white shark, Hippopotamus, Rhinoceros | unknown | null | unknown | Not scored |

Matching tiers alone are insufficient: only equal known bite points can be
compared. The source-tier definitions above and environment review below are
unchanged.

## Twelve-animal expansion — Oct 25, 2026

Citation text is public; population caveats, assumptions, and review notes remain
in internal `note` fields. No missing speed or length is guessed.

| Animal | Mass (kg), tier | Length (m), tier | Mass / length attribution |
|---|---|---|---|
| Tiger | 235, 3 | 2.8 head-body, 3 | Smith et al. (1983), *J. Wildl. Manage.* 47:255–259, via Wikipedia; Wikipedia length |
| Polar bear | 398, 1 | 2.26 head-body, 1 | Rode, Amstrup & Regehr (2010), *Ecol. Appl.* 20:768–782 |
| African bush elephant | 6000, 2 | unknown, null | Larramendi (2016), *Acta Palaeontol. Pol.* 61:537–574 |
| Orca | 4860, 3 | 7.2 total, 1 | AMMPA killer whale fact sheet / Kotik et al. (2022), *Mar. Mamm. Sci.* |
| Komodo dragon | 66, 1 | 1.46 snout-vent, 1 | Jessop et al. (2006), *Oikos* 112:422–429 |

Tiger mass is seven Chitwan males via a secondary source (primary not yet read).
Its 2.8 m length is the upper end of Wikipedia's 1.4–2.8 m range, not a matched
cohort mean. Polar bear mass is asymptotic male mass for the Southern Beaufort
Sea. Orca mass is two captive adult males, not the length study's sample.
Komodo values describe the largest 15% of wild dragons, sex unrecorded; the
adult-male app profile does not establish the sample's sex.

| Animal | Bite (N) | Tier | Bite point | Attribution |
|---|---:|---:|---|---|
| Tiger | 1472 | 2 | canine | Christiansen & Wroe (2007), Table 1 |
| Polar bear | 1647 | 2 | canine | Christiansen & Wroe (2007), Table 1 |
| Komodo dragon | 149 | 1 | front teeth (`front_teeth`) | D'Amore et al. (2011), *PLoS ONE* 6:e26226, measured |
| African bush elephant, Orca | unknown | null | unknown | Not compared |

Christiansen & Wroe (2007) masses are literature averages weighted by sex ratio,
**not specimen masses**. Their bite estimates do not imply a mass-matched
specimen for Lion, Grizzly bear, Tiger, or Polar bear.

New environment references: Smithsonian National Zoo (Tiger, tier 3);
Pagano et al. (2012), *Can. J. Zool.* 90:663–676 (Polar bear, tier 1);
West (2002), *News Physiol. Sci.* 17:47–50 (Elephant, tier 1);
NOAA Fisheries (Orca, tier 3); Akron Zoo (Komodo dragon, tier 3).
Levels remain model assumptions about fighting, not measured swimming scores.
Grizzly deep water is now **hampered**, not cannot; the historical review below
is retained as historical context, not the current environment table.

All five temperament labels have null tiers: Tiger, Orca, Komodo dragon
aggressive; Polar bear, African bush elephant defensive. Styles are narration
labels, unsourced and unscored.

Hippo bite caveat: the widely shared 8,100 N ('1,800 psi') traces to a TV
segment and has been repeated in papers without a measurement. Komodo dragons
have a weak bite; slashing and venom are outside this engine's scoring.

## Roster batch 1 — Dec 28, 2026

Four animals added: spotted hyena, Pantanal jaguar, gray wolf, American plains
bison. All are adult-male profiles. Citation text is public; population caveats
and review notes stay in internal `note` fields. Length and speed are null (none
supplied, none guessed). Temperament and fighting-style labels are unsourced
model assumptions (tier null), like the five additions above.

| Animal | Mass (kg), tier | Source and population |
|---|---:|---|
| Spotted hyena | 60.9, 3 | Hayssen & Noonan (2021), *Mammalian Species* 53(1000):1–22, doi:10.1093/mspecies/seab002. Population: southern Africa pooled (Botswana, Malawi, Namibia, South Africa, Zimbabwe, Zambia), 50 males, mean 60.9 kg (range 49.0–79.0), pooled by the account from seven older sources (Deanne 1962; Wilson 1968; Smuts 1973; Racey & Skinner 1979; Mills 1984; van Jaarsveld et al. 1984; Skinner & Chimimba 2005). In the same account, East African males average 48.7 kg (n=25). Tier 3: only the account was read, the seven sources were not traced, and one is a reference book, so this is a pooled reference summary rather than a traced measurement |
| Pantanal jaguar | 99.5, 1 | Hoogesteijn & Mondolfi (1996), *Bull. Florida Mus. Nat. Hist.* 39(6):195–219, Table 2 (male mass by site). 24 Pantanal males. Read in the original PDF. Forest jaguars in the same table are much lighter (Amazon 83.6 kg, Central America 56.1 kg) |
| Gray wolf | 54, 2 | MacNulty et al. (2009), *J. Anim. Ecol.* 78, doi:10.1111/j.1365-2656.2008.01517.x. Yellowstone male growth curve: the fitted value for males at the ~4.75-year breakpoint (prime age), not an adult mean. The National Park Service 50 kg figure is tier 3 and not used |
| American plains bison | 816, 1 | Licht (2016), *Rangelands* 38(3):138–144, doi:10.1016/j.rala.2016.02.003. Mean of males 10.5 years and older at three Northern Great Plains national parks (Badlands, Theodore Roosevelt, Wind Cave) |

| Animal | Bite (N) | Tier | Bite point | Attribution |
|---|---:|---:|---|---|
| Spotted hyena | 565.7 | 2 | canine | Christiansen & Wroe (2007), Table 1 |
| Pantanal jaguar | 887 | 2 | canine | Christiansen & Wroe (2007), Table 1 |
| Gray wolf | 493.5 | 2 | canine | Christiansen & Wroe (2007), Table 1 |
| American plains bison | unknown | null | unknown | No comparable value; not scored. Horns are not scored |

Christiansen & Wroe (2007) masses are sex-weighted literature averages, so each
bite and its mass come from different samples (the jaguar bite is not
Pantanal-specific). The hyena canine estimate leaves out the rear-tooth bone
cracking that hyenas are known for.

| Animal | Land | Shallow | Deep | Environment sources (tier null; habitat use only) |
|---|---|---|---|---|
| Spotted hyena | full | hampered | hampered | Hayssen & Noonan (2021) for terrestrial habitat; no water-use source |
| Pantanal jaguar | full | full | hampered | Eriksson et al. (2022), *Ecology* 103, doi:10.1002/ecy.3543 (Pantanal jaguars use aquatic habitat and prey heavily) |
| Gray wolf | full | hampered | hampered | Stronen et al. (2014), *BMC Ecol.* 14:11, doi:10.1186/1472-6785-14-11 (coastal wolves cross water between islands); `hampered`, not `cannot` |
| American plains bison | full | hampered | hampered | Steenweg et al. (2016), *PLOS ONE* 11(2):e0150065, doi:10.1371/journal.pone.0150065 (a Banff reintroduction habitat and carrying-capacity model, not a measurement of land or water use); no water-use source |

All four environment levels are owner decisions (Dec 28, 2026) and model
assumptions. Habitat use does not measure fighting performance in water.

### Held back: bull shark and giant otter

Both were proposed for this batch and stay **out of `traits.json`** for now. The
sources are no longer the blocker (below); two representativeness questions are
open and are the owner's call.

**Bull shark.** Planned values: a specimen mass and a 2,128 N anterior
(front-teeth) bite, Habegger et al. (2012), *Zoology* 115:354–364,
doi:10.1016/j.zool.2012.04.007. The abstract confirms 2,128 N as the maximum
theoretical anterior bite over the series (73–285 cm total length, 36 to 2,128 N
anterior and 170 to 5,914 N posterior). The Builder could not read the full text
(paywalled; the author's open thesis copy sat behind a bot challenge). Review
confirmed 192,976 g and 285 cm for the largest shark from openly readable
material (not a full-text read); the specimen's sex is unverified. Open question:
is a single specimen representative when the other animals use male masses, or
does the profile need a different source? Owner terrain decision for when it is added: land cannot,
shallow water full, deep water full, citing habitat-use sources (Daly et al.
2014, *PLOS ONE*; NOAA species guide) the way existing rows do. The great white
stays `cannot` in shallows. Use the anterior bite only; the posterior value stays
out of scoring.

**Giant otter.** Planned value: the 26–32 kg historical adult-male range,
Duplaix (1980), *Rev. Ecol. (Terre Vie)* 34(4), doi:10.3406/revec.1980.4073,
cited by Noonan, Prout & Hayssen (2017), *Mammalian Species*,
doi:10.1093/mspecies/sex012. Read in Duplaix (p. 508): "Adult males ... weigh
26-32 kg ... These are tentative data as the actual size of the 'giant' otter has
raised much speculation." Review confirmed the range in Noonan et al. (2017) and
that the captive male maximum is 22.5 kg (Rosas et al. 2009, as cited there).
Duplaix's Table III (p. 510) also has one individually weighed adult male, 24 kg
(Sanderson 1950). Open question: which value represents an adult male, one
animal, a range endpoint or midpoint, or a captive figure? A bite of 414.6 N
(canine, Christiansen & Wroe 2007) is planned.

## functions_in review (historical review)

These references now support the environment levels in METHODOLOGY.md. They document habitat use, not fighting performance; levels remain model assumptions.

All seven supplied lists and all numerical measurements are retained unchanged.
This review applies the existing source tiers above: zoo, aquarium, museum and
park service pages are tier-3 reference summaries, not tier-2 research models.
Peer-reviewed primary observations qualify for tier 1 only when they directly
support the list as written. The two primary papers below do not validate their
respective retained lists, so those lists remain null rather than inheriting a
paper's tier.

### Lion — land — null

[San Francisco Zoo, African lion](https://www.sfzoo.org/african-lion/) describes
primarily terrestrial life. [Braczkowski et al. (2024), *Long-distance swimming by
African lions in Uganda*, Ecology and Evolution, doi:10.1002/ece3.11597](https://pmc.ncbi.nlm.nih.gov/articles/PMC11236087/)
documents swimming by male lions. The retained land-only list is contradicted
as an exhaustive locomotion claim; it remains an unresolved model assumption,
not a demonstrated inability to function in water. Swimming observations alone
do not establish water fighting capability.

### Grizzly bear — land, shallow_water — null

NPS Katmai's [Brown Bear FAQ, questions 2 and 5](https://www.nps.gov/katm/learn/photosmultimedia/brown-bear-frequently-asked-questions.htm)
documents river fishing and explains the grizzly/coastal brown bear distinction.
Its [Mammals page](https://www.nps.gov/katm/learn/nature/natscimamm.htm) describes
swimming and diving. These are same-species observations, not measurements of
this inland grizzly profile or the same population/subspecies. The retained
deep-water exclusion is an unresolved model assumption, not an inability to swim.

### Saltwater crocodile — land, shallow_water, deep_water — 3

[Australian Museum, Estuarine Crocodile](https://australian.museum/learn/animals/reptiles/estuarine-crocodile/)
describes coming onto land to scavenge, river/estuary use, shallow-water hunting
and open-ocean crossings. This supports broad environmental access, not equal
performance across environments or fighting ability. Ocean crossing does not
establish a measured diving-depth limit.

### Gorilla — land — null

[Denver Zoo, Western Lowland Gorilla](https://denverzoo.org/animals/western-lowland-gorilla/)
supports terrestrial knuckle walking. [Breuer, Ndoundou-Hockemba and Fishlock
(2005), *First Observation of Tool Use in Wild Gorillas*, PLoS Biology,
doi:10.1371/journal.pbio.0030380](https://pmc.ncbi.nlm.nih.gov/articles/PMC1236726/)
observes adult females wading with support. That does not establish adult male
swimming capability or an all-species boundary for the generic Gorilla profile.
The retained land-only list is an unresolved model assumption, not proof that
gorillas cannot enter shallow water.

### Hippopotamus — land, shallow_water — 3

[San Diego Zoo Wildlife Alliance, Hippo](https://animals.sandiegozoo.org/animals/hippo)
describes common/river hippos grazing and traveling on land, wallowing in shallow
water, and moving underwater by walking or pushing off from the bottom rather
than swimming. The retained mapping assumes reachable substrate and air;
omitting deep water does not establish that every deep river is inaccessible.

### Great white shark — shallow_water, deep_water — 3

[Aquarium of the Pacific, Great White Shark](https://www.aquariumofpacific.org/onlinelearningcenter/species/great_white_shark)
describes bays, surf and offshore habitat; [Monterey Bay Aquarium, White shark](https://www.montereybayaquarium.org/animals-the-ocean/animals-a-to-z/white-shark)
describes surface-to-deep ocean use. These support aquatic habitat access, not
land locomotion. Shallow water must still allow clearance, full submersion, gill
ventilation and movement for the supplied adult size, not any puddle or wading
depth. No minimum clearance is defined by the enum.

### Rhinoceros — land, shallow_water — null

[Maryland Zoo, Southern White Rhinoceros](https://www.marylandzoo.org/animal/southern-white-rhinoceros/)
describes savannah life and wallowing in mud holes. White rhino is the
interpretation implied by the supplied measurement links, not all rhino species.
Wallowing alone does not verify unrestricted shallow-water locomotion or fighting;
safe depth and footing are unspecified, so the retained list remains unresolved.

### Model and narration limits

The environment labels have no numeric depth, current, salinity, duration or
substrate definition. Missing an environment from a list is not evidence of
physiological impossibility. Per METHODOLOGY.md Step 1, the engine still applies
these lists as hard gates even when their source tier is null. Habitat evidence
does not validate gate outcomes. Resolving these boundaries requires an explicit
definition of "function" and a separate model decision, not an inferred score or
invented measurements.

Updating these source tiers can change evidence-quality labels, not the supplied
lists, numerical inputs or scoring formula. functions_in is excluded from narrator
evidence entirely, regardless of tier. The TODO-reference safeguard remains in
place for other traits. None of the reviewed sources establishes hypothetical
matchup success.
