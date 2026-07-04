import { GooglePlayApiClient } from '../../api';
import { GoogleConfigReader } from '../../config/reader';
import { GoogleConfigWriter } from '../../config/writer';
import { GoogleData } from '../../data';
import { DetailsTask } from '../details';

jest.mock('../../../../ora');

function createContext(): GoogleData {
  const client = {
    getDetailsAsync: jest.fn().mockResolvedValue({ contactEmail: 'dev@example.com' }),
    patchDetailsAsync: jest.fn().mockResolvedValue({}),
  } as unknown as GooglePlayApiClient;

  return { client, packageName: 'com.example.app', editId: 'edit-1', listings: {} };
}

describe(DetailsTask, () => {
  it('downloads the details into the config writer', async () => {
    const context = createContext();
    const writer = new GoogleConfigWriter();

    await new DetailsTask().downloadAsync({ config: writer, context });

    expect(writer.schema.contact).toMatchObject({ email: 'dev@example.com' });
  });

  it('skips the upload when no contact is configured', async () => {
    const context = createContext();
    await new DetailsTask().uploadAsync({ config: new GoogleConfigReader({}), context });

    expect(context.client.patchDetailsAsync).not.toHaveBeenCalled();
  });

  it('patches the details from the configured contact', async () => {
    const context = createContext();
    const config = new GoogleConfigReader({ contact: { email: 'dev@example.com' } });

    await new DetailsTask().uploadAsync({ config, context });

    expect(context.client.patchDetailsAsync).toHaveBeenCalledWith('com.example.app', 'edit-1', {
      contactEmail: 'dev@example.com',
      contactPhone: undefined,
      contactWebsite: undefined,
    });
  });
});
