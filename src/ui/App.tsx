import { NetDebug } from './NetDebug';

export function App() {
  if (new URLSearchParams(location.search).get('debug') === 'net') return <NetDebug />;
  return <h1>Дурак</h1>;
}
