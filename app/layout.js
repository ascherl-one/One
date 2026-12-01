import './globals.css'

export const metadata = {
  title: 'One',
  description: 'One Goal. One Month.',
}

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
