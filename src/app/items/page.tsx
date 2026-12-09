import { MyItemsClient } from '@/components/items/my-items-client';
import { Navbar } from '@/components/layout/navbar';
import { getPageUser } from '@/lib/auth/session';

export const dynamic = 'force-dynamic';

export default async function MyItemsPage() {
  const { user, isDemo, persona } = await getPageUser('/login?next=/items');

  return (
    <div className="min-h-screen bg-[#F5F1E8]">
      <Navbar userEmail={user.email} isDemo={isDemo} activePersona={persona?.key} />
      <main id="main-content" tabIndex={-1} className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10">
        <MyItemsClient />
      </main>
    </div>
  );
}
