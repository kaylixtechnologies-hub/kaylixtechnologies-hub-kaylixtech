import React from 'react';
import type { DisplayCurrency } from '../lib/currency';
import {
  RetailDepartmentWorkspace,
  type DepartmentConfig,
} from './RetailDepartmentWorkspace';

interface RecreationalPanelProps {
  currency: DisplayCurrency;
  onDataChanged?: () => void;
}

const RECREATIONAL_CONFIG: DepartmentConfig = {
  department: 'recreational',
  pageTitle: 'Recreational Lounge, Drinks & Snacks',
  pageSubtitle:
    'Manage gym lounge inventory, protein shakes, hydration drinks, healthy snacks, recreational passes, counter sales, and revenue reports.',
  inventoryTabLabel: 'Drinks & Snacks Inventory',
  salesTabLabel: 'Record Sale (POS)',
  reportTabLabel: 'Sales Report',
  addButtonLabel: 'Add Drink / Snack / Pass',
  categories: ['Drinks', 'Smoothies & Shakes', 'Snacks', 'Recreational Lounge'],
  defaultCategory: 'Drinks',
  showHealthFields: false,
  emptyInventoryHint: 'No drinks, snacks, or lounge passes match your current filter.',
  checkoutButtonLabel: 'Complete Sale & Deduct Stock',
};

export const RecreationalPanel: React.FC<RecreationalPanelProps> = ({
  currency,
  onDataChanged,
}) => {
  return (
    <RetailDepartmentWorkspace
      config={RECREATIONAL_CONFIG}
      currency={currency}
      onDataChanged={onDataChanged}
    />
  );
};
