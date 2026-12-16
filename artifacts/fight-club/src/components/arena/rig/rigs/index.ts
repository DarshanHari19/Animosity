/** Every animal, loaded up front: for the lab and the tests. Pages go through `./registry`. */
import { CROCODILE } from "./crocodile";
import { ELEPHANT } from "./elephant";
import { LION } from "./lion";
import { GORILLA } from "./gorilla";
import { ORCA } from "./orca";
import { SHARK } from "./shark";
import { GRIZZLY } from "./grizzly";
import { POLAR_BEAR } from "./polar";
import { TIGER } from "./tiger";
import { RHINO } from "./rhino";
import { HIPPO } from "./hippo";
import { KOMODO } from "./komodo";
import { RIGS, SPECIES } from "./registry";

Object.assign(RIGS, { Lion: LION, "Saltwater crocodile": CROCODILE, "African bush elephant": ELEPHANT, Orca: ORCA, Gorilla: GORILLA, "Great white shark": SHARK, Tiger: TIGER, "Grizzly bear": GRIZZLY, "Polar bear": POLAR_BEAR, Rhinoceros: RHINO, Hippopotamus: HIPPO, "Komodo dragon": KOMODO });

export { RIGS, SPECIES };
