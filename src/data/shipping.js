export const initialShippingSettings = {
  processingMinDays: 1,
  processingMaxDays: 2,
  standardEnabled: true,
  standardCharge: 80,
  freeShippingThreshold: 0,
  standardMinDays: 3,
  standardMaxDays: 5,
  porter: {
    enabled: true,
    bookedBy: 'customer',
    paidBy: 'customer',
  },
  deliveryAreas: [
    {
      id: 'area-india',
      name: 'India service area',
      pinPrefixes: ['1', '2', '3', '4', '5', '6', '7', '8'],
      leadDays: 3,
      enabled: true,
    },
  ],
  couriers: [
    {
      id: 'courier-delhivery',
      name: 'Delhivery',
      trackingUrl: 'https://www.delhivery.com/track/package/',
      enabled: true,
      pickupEnabled: true,
    },
    {
      id: 'courier-bluedart',
      name: 'Blue Dart',
      trackingUrl: 'https://www.bluedart.com/tracking',
      enabled: true,
      pickupEnabled: true,
    },
  ],
  pickup: {
    enabled: true,
    processingHours: 12,
    schedule: 'Monday–Saturday, 10:00 AM–6:00 PM',
    address: 'Office No. 237, 2nd Floor, XION Mall, Hinjawadi, Pune – 411057',
  },
}
