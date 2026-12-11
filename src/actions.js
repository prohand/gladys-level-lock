// -----------------------------------------------------------------------------
// Manifest actions: the buttons of the Configuration screen (manifest
// `actions`). index.js registers each one with `gladys.onAction(key, ...)`;
// the resolved multi-language message is shown under the button.
// -----------------------------------------------------------------------------

export const ACTIONS = {
  // Read the account now and list the locks found.
  test_connection: (service) => service.testConnection(),

  // Two-factor authentication: Level sends a code by email or SMS...
  send_2fa_code: (service, fields) => service.sendTwoFactorCode(fields.method),

  // ...that the user types here. The code is hashed before it leaves.
  confirm_2fa_code: (service, fields) => service.confirmTwoFactorCode(fields.code),
};
