import RAPIER from '@dimforge/rapier2d-compat';
import { SpinLabApp } from './spinLabApp';
import '../style.css';
import './spinLab.css';

async function boot() {
  await RAPIER.init();

  const root = document.querySelector<HTMLElement>('#app');
  if (!root) {
    throw new Error('Missing #app root');
  }

  await new SpinLabApp(root, RAPIER).start();
}

boot().catch((error) => {
  console.error(error);
  document.body.textContent = 'Spin Lab failed to start';
});
