import { RepositoryProvider } from "./app/RepositoryContext";
import { AppBootstrap } from "./app/AppBootstrap";
import { AppRouter } from "./app/AppRouter";
import "./App.css";

function App() {
  return (
    <RepositoryProvider>
      <AppBootstrap>
        <AppRouter />
      </AppBootstrap>
    </RepositoryProvider>
  );
}

export default App;
