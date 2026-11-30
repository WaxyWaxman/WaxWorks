// The routes this order's shell sends people to. One place, so the M-04 U
// order's Create Store form lands where the shell already points (E-01 d36).
export const SIGN_IN = "/sign-in";
export const PERSONAL_SIGN_IN = "/sign-in/personal";
/** E-01 d36: where an Owner with no Store lands. The form is M-04-U-M1's (A-111); the route is under (org). */
export const CREATE_STORE = "/stores/new";
/** O-01 d3, d6 at M1: the minimal Stores list the store account reset sits on (this order's approval, row 31). */
export const STORES = "/stores";
/** M-04's Users area (A-55), a back-office route behind the manager-only line. */
export const USERS = "/users";
/** S-01's administration area (A-90): where a System Administrator's session lands. */
export const ADMIN = "/admin";
export const CREATE_ORGANIZATION = "/admin/organizations/new";
export const ACCEPT = "/auth/confirm";
export const HOME = "/";
