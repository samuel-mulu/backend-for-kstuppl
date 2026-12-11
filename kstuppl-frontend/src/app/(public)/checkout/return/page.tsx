import type { Metadata } from 'next';
import { Suspense } from 'react';
import { CheckoutReturn } from './checkout-return';

export const metadata: Metadata = { title: 'Payment status', robots: { index: false } };

export default function CheckoutReturnPage() {
  return (
    <div className="container-page max-w-2xl py-16">
      <Suspense>
        <CheckoutReturn />
      </Suspense>
    </div>
  );
}
