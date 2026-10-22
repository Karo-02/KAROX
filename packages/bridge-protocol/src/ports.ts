/**
 * §4: the loopback ports the KAROX desktop bridge tries, in order, before it
 * falls back to an ephemeral port, and that the KAROX extension sweeps.
 *
 * KAROX owns this range, ten above Motrix's 16802–16806, so a side-by-side
 * Motrix and KAROX never contend for the same candidate port and the KAROX
 * extension's sweep never lands on a Motrix bridge first. Peers that do not
 * sweep this range, such as the official Motrix extension, still reach KAROX
 * through Native Messaging: the host reads the real port from `endpoint.json`.
 *
 * This module has no imports so the extension can depend on it alone.
 */
export const BRIDGE_CANDIDATE_PORTS = Object.freeze([
  16812, 16813, 16814, 16815, 16816,
] as const)
