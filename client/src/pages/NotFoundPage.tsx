import { Link } from 'react-router-dom';
import { buttonClasses } from '../components';

export function NotFoundPage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-md bg-paper px-lg text-center">
      <h1 className="text-page-title text-ink">Page not found</h1>
      <p className="text-body-md text-ink-muted">The page you asked for does not exist.</p>
      <Link to="/" className={buttonClasses('primary')}>
        Go to the start page
      </Link>
    </div>
  );
}
