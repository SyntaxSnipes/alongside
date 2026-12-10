import { hrefFor } from './routes';

export function HomePage() {
  return (
    <>
      <p className="lede">
        One offline tool with two faces, sharing one set of audit data: it ranks which access fixes to fund
        first, and gives wheelchair users and blind or low-vision pedestrians routes labelled by how much we
        actually know about each path.
      </p>
      <ul className="area-list">
        <li>
          <a href={hrefFor('owner')}>Owner dashboard</a>
          <p>For whoever owns the space: barriers found, trips blocked, and fixes ranked by trips unlocked per dirham.</p>
        </li>
        <li>
          <a href={hrefFor('nav')}>Find a route</a>
          <p>For pedestrians: step-free or blind and low-vision routes, with every segment marked verified, estimated or unknown.</p>
        </li>
        <li>
          <a href={hrefFor('audit')}>Field audit</a>
          <p>For the audit team: record barriers and checked segments on a phone, with no signal needed.</p>
        </li>
      </ul>
    </>
  );
}
