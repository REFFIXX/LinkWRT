// Burrow registers the key on first connect. Only the account and provider
// need to be ready at this point.
export function connectionIssue(tunnel: {
  action_required?: string | null | undefined;
  runnable?: boolean | undefined;
  state?: string | undefined;
  configured?: boolean | undefined;
  instance?: string;
  enabled?: boolean;
}): string | undefined {
  switch (tunnel.action_required) {
    case 'login':
      return 'Sign in to this provider account before connecting.';
    case 'second_factor':
      return 'Enter the verification code for your VPN account.';
    case 'set_account':
      return 'Assign a provider account to this tunnel before connecting.';
    case 'account_unavailable':
      return 'The VPN account for this tunnel is unavailable.';
    case 'account_change':
      return 'Finish changing the VPN account before you connect.';
    case 'renew_key':
      return 'Select “Renew key” to register a new tunnel key.';
    case null:
    case undefined:
    case '':
      return tunnel.runnable === false ? 'Check the VPN provider and account settings for this tunnel.' : undefined;
    default:
      return 'Your VPN provider requires another step. Check your account settings.';
  }
}

/** A tunnel with no WireGuard key is `not_configured`. Connect is what registers that key.
 * Login, choosing an account, and (for AirVPN) selecting a device still have to happen first. */
export function tunnelCanConnect(
  tunnel: {
    action_required?: string | null | undefined;
    provider?: string | null | undefined;
    state?: string | undefined;
    runnable?: boolean | undefined;
  },
  settings?: { provider_options?: Record<string, string> | undefined },
): boolean {
  return tunnelConnectBlockReason(tunnel, settings) === undefined;
}

export function tunnelConnectBlockReason(
  tunnel: {
    action_required?: string | null | undefined;
    provider?: string | null | undefined;
    state?: string | undefined;
    runnable?: boolean | undefined;
  },
  settings?: { provider_options?: Record<string, string> | undefined },
): string | undefined {
  const problem = connectionIssue(tunnel);
  if (problem !== undefined) return problem;
  if (
    tunnel.provider === 'airvpn' &&
    tunnel.state === 'not_configured' &&
    settings !== undefined &&
    (settings.provider_options?.['device'] ?? '').trim() === ''
  ) {
    return 'Choose an AirVPN device in Tunnel settings and save before connecting.';
  }
  return undefined;
}
