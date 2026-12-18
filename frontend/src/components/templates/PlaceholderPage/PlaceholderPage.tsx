import { Card } from '../../atoms';

export interface PlaceholderPageProps {
  title: string;
  /** Owning module, e.g. "M2". */
  owner: string;
}

/** Stand-in content for a module page that hasn't been built yet. */
export const PlaceholderPage = ({ title, owner }: PlaceholderPageProps) => (
  <Card>
    <h1 className="text-2xl font-semibold text-gray-900">{title}</h1>
    <p className="mt-2 text-gray-600">Owned by {owner} — replace this placeholder.</p>
  </Card>
);
