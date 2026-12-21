import { useState } from 'react';
import type { InspectionRecord } from '../../shared/models';
import type { CustomerConfig } from '../../shared/domain';
import { InspectionCard } from './InspectionCard';

export function Dashboard({ inspections, shopId, customerConfig }: {
  inspections: InspectionRecord[];
  shopId: string;
  customerConfig: CustomerConfig;
}) {
  // One card open at a time; all collapsed on load. Keyed by session so
  // background refreshes keep the open card.
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const sorted = [...inspections].sort((a, b) => b.updatedAt - a.updatedAt);
  return (
    <div className="dashboard">
      {sorted.map(record => (
        <InspectionCard
          key={record.sessionId}
          record={record}
          shopId={shopId}
          customerConfig={customerConfig}
          expanded={expandedId === record.sessionId}
          onExpandedChange={open => setExpandedId(open ? record.sessionId : null)}
        />
      ))}
    </div>
  );
}

