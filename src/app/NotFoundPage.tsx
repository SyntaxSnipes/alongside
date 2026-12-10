import { hrefFor } from './routes';

export function NotFoundPage() {
  return (
    <p>
      There is no page at this address. <a href={hrefFor('home')}>Go to the start page</a>.
    </p>
  );
}
