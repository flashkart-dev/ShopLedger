# Repository Guidelines

## Project Structure

`server.js` starts the Express application, and `config.js` holds application configuration.

HTTP handlers live in `routes/`; business logic for orders, inventory, pricing, tax, invoices, reports, and the ledger lives in `lib/`.

The browser interface is in `public/` (`index.html`, `js/app.js`, and `css/style.css`), while `data/db.json` contains the local JSON data store.

## Development Commands

Run `npm install` to install dependencies, then `npm start` to launch the server using `node server.js`.

There is no build command configured.

`npm test` currently exits with an error because no test suite is configured; do not treat it as a passing check.

## Code Style and Naming

Use the existing CommonJS and Express patterns, two-space indentation, and semicolons in JavaScript.

Use descriptive camelCase names for JavaScript variables and functions, and keep route modules focused on their resource or feature (for example, `routes/products.js`).

No formatter or linter is configured, so keep changes consistent with nearby files and avoid adding tooling without a project need.

## Testing

The repository does not currently include automated tests or a configured test framework.

For changes, run `npm start` and exercise the affected route or browser flow locally; include reproducible manual checks in the pull request.

If adding tests, establish a test framework and update the `test` script so contributors can run the checks with `npm test`.

## Commits and Pull Requests

Git history is not available in this checkout, so no established commit subject convention could be confirmed.

Write concise commit subjects that describe the change, such as `Fix order total rounding`.

Pull requests should explain the user-visible or data impact, list validation performed, link a related issue when available, and include screenshots for UI changes.

## Configuration and Data

Review `config.js` before changing runtime settings, and do not commit credentials or private deployment values.

Changes to `data/db.json` can affect local application state; avoid replacing or reformatting existing records as part of unrelated code changes.
