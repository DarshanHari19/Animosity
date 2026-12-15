/** Every animal, loaded up front: for the lab and the tests. Pages go through `./registry`. */
import { CROCODILE } from "./crocodile";
import { ELEPHANT } from "./elephant";
import { LION } from "./lion";
import { ORCA } from "./orca";
import { RIGS, SPECIES } from "./registry";

Object.assign(RIGS, { Lion: LION, "Saltwater crocodile": CROCODILE, "African bush elephant": ELEPHANT, Orca: ORCA });

export { RIGS, SPECIES };
