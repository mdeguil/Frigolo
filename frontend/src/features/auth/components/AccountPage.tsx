import { useAccount } from '../hooks/useAccount';
import { DeleteAccount } from './DeleteAccount';
import { SignOut } from './SignOut';

export function AccountPage() {
  const state = useAccount();

  if (state.status !== 'signed-in') return null;

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 p-6">
      <h1 className="font-display text-4xl text-primary">Mon compte</h1>
      <div className="wrap-anywhere rounded-card bg-surface p-4 shadow">
        <p>{state.account.name}</p>
        <p className="text-ink-muted text-sm">{state.account.email}</p>
      </div>
      <SignOut accountId={state.account.id} />
      <DeleteAccount accountId={state.account.id} />
    </main>
  );
}
