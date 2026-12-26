import './styles/base.css';
import './styles/components.css';
import { render } from 'preact';
import { App } from './app';
import { navigate } from './router';

const root = document.getElementById('app');
if (!root) {
  throw new Error('#app 容器缺失');
}

// 首屏无 hash 时补默认路由，保证返回键行为可预期
if (!window.location.hash) {
  navigate('today');
}

render(<App />, root);
