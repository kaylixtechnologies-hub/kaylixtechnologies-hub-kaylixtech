import React from 'react';
import type { DisplayCurrency } from '../lib/currency';
import {
  RetailDepartmentWorkspace,
  type DepartmentConfig,
} from './RetailDepartmentWorkspace';

interface AccessoriesHealthPanelProps {
  currency: DisplayCurrency;
  onDataChanged?: () => void;
}

const ACCESSORIES_HEALTH_CONFIG: DepartmentConfig = {
  department: 'accessories_health',
  pageTitle: 'Gym Accessories & Health Wellness Pharmacy',
  pageSubtitle:
    'Track training gear, sports supplements, OTC recovery drugs, first-aid supplies, batch expiry controls, dispensing sales, and sales reports.',
  inventoryTabLabel: 'Accessories & Health Stock',
  salesTabLabel: 'Dispense / Sell',
  reportTabLabel: 'Sales & Dispensing Report',
  addButtonLabel: 'Add Accessory / Health Item',
  categories: [
    'Gym Accessories',
    'Sports Supplements',
    'Health & Recovery Drugs (OTC)',
    'First Aid & Care',
  ],
  defaultCategory: 'Gym Accessories',
  showHealthFields: true,
  emptyInventoryHint: 'No gym accessories, supplements, or health items match your current filter.',
  checkoutButtonLabel: 'Complete Sale & Record Dispensing',
  safetyBanner:
    'OTC Sports Health & Recovery Policy: Only non-prescription gym recovery remedies, supplements, and first-aid essentials may be stocked. Expired batches are automatically blocked at checkout; always confirm dosage/usage guidance with the customer.',
};

export const AccessoriesHealthPanel: React.FC<AccessoriesHealthPanelProps> = ({
  currency,
  onDataChanged,
}) => {
  return (
    <RetailDepartmentWorkspace
      config={ACCESSORIES_HEALTH_CONFIG}
      currency={currency}
      onDataChanged={onDataChanged}
    />
  );
};
