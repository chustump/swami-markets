export const metadata = {
  title: 'Swami Callouts',
  description: 'Stock callouts with entry, stop and targets, displayed on live TradingView charts',
  manifest: '/callouts.webmanifest',
  appleWebApp: { capable: true, title: 'Swami Callouts', statusBarStyle: 'black-translucent' },
  icons: { icon: '/callouts-icon.svg', apple: '/callouts-icon.svg' },
};
export const viewport = { themeColor: '#060710' };

export default function CalloutsLayout({ children }) {
  return children;
}
