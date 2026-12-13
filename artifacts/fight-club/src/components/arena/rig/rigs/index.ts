import type { Rig, Species } from "../types";
import { CROCODILE } from "./crocodile";
import { ELEPHANT } from "./elephant";
import { LION } from "./lion";

export const RIGS: Record<Species, Rig> = {
  Lion: LION,
  "Saltwater crocodile": CROCODILE,
  "African bush elephant": ELEPHANT,
};

export const SPECIES = Object.keys(RIGS) as Species[];
