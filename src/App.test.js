import {render,screen} from '@testing-library/react';
import App from './App';
jest.mock("./audio",()=>({Music:{play:jest.fn(),stop:jest.fn()},initAudio:jest.fn()}));
HTMLCanvasElement.prototype.getContext=()=>new Proxy({},{get:()=>()=>({addColorStop(){}})});

test('renders the launch control on the home screen',()=>{
  render(<App/>);
  expect(screen.getByRole('button',{name:/準備發射/})).toBeInTheDocument();
});
