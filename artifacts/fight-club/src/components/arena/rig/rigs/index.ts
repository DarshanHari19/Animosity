/** Every animal, loaded up front: for the lab and the tests. Pages go through `./registry`. */
import { CROCODILE } from "./crocodile";
import { ELEPHANT } from "./elephant";
import { LION } from "./lion";
import { GORILLA } from "./gorilla";
import { ORCA } from "./orca";
import { SHARK } from "./shark";
import { TIGER } from "./tiger";
import { RIGS, SPECIES } from "./registry";

Object.assign(RIGS, { Lion: LION, "Saltwater crocodile": CROCODILE, "African bush elephant": ELEPHANT, Orca: ORCA, Gorilla: GORILLA, "Great white shark": SHARK, Tiger: TIGER });

export { RIGS, SPECIES };
