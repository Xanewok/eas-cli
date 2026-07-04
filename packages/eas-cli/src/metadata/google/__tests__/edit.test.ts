import { GooglePlayApiClient } from '../api';
import { createEditAsync, finalizeEditAsync } from '../edit';

jest.mock('../../../ora');

function createClientMock(): jest.Mocked<
  Pick<GooglePlayApiClient, 'insertEditAsync' | 'commitEditAsync' | 'deleteEditAsync'>
> {
  return {
    insertEditAsync: jest.fn().mockResolvedValue({ id: 'edit-1' }),
    commitEditAsync: jest.fn().mockResolvedValue(undefined),
    deleteEditAsync: jest.fn().mockResolvedValue(undefined),
  };
}

describe(createEditAsync, () => {
  it('inserts an edit and returns its id', async () => {
    const client = createClientMock();
    const editId = await createEditAsync(client as any, 'com.example.app');

    expect(editId).toBe('edit-1');
    expect(client.insertEditAsync).toHaveBeenCalledWith('com.example.app');
  });
});

describe(finalizeEditAsync, () => {
  function context(): {
    client: ReturnType<typeof createClientMock>;
    packageName: string;
    editId: string;
  } {
    return { client: createClientMock(), packageName: 'com.example.app', editId: 'edit-1' };
  }

  it('commits on success, defaulting to ERROR_IF_IN_REVIEW and threading changesNotSentForReview', async () => {
    const ctx = context();
    await finalizeEditAsync(ctx as any, true, { changesNotSentForReview: true });

    expect(ctx.client.commitEditAsync).toHaveBeenCalledWith('com.example.app', 'edit-1', {
      changesNotSentForReview: true,
      changesInReviewBehavior: 'ERROR_IF_IN_REVIEW',
    });
    expect(ctx.client.deleteEditAsync).not.toHaveBeenCalled();
  });

  it('deletes the edit on failure without committing (nothing partial lands)', async () => {
    const ctx = context();
    await finalizeEditAsync(ctx as any, false);

    expect(ctx.client.commitEditAsync).not.toHaveBeenCalled();
    expect(ctx.client.deleteEditAsync).toHaveBeenCalledWith('com.example.app', 'edit-1');
  });

  it('best-effort deletes the edit when the commit itself throws, then rethrows', async () => {
    const ctx = context();
    ctx.client.commitEditAsync.mockRejectedValue(new Error('commit failed'));

    await expect(finalizeEditAsync(ctx as any, true)).rejects.toThrow('commit failed');
    expect(ctx.client.deleteEditAsync).toHaveBeenCalledWith('com.example.app', 'edit-1');
  });

  it('does not mask the commit error when the best-effort delete also fails', async () => {
    const ctx = context();
    ctx.client.commitEditAsync.mockRejectedValue(new Error('commit failed'));
    ctx.client.deleteEditAsync.mockRejectedValue(new Error('delete failed'));

    await expect(finalizeEditAsync(ctx as any, true)).rejects.toThrow('commit failed');
  });

  it('always deletes and never commits on a pull (success: false)', async () => {
    const ctx = context();
    await finalizeEditAsync(ctx as any, false);

    expect(ctx.client.commitEditAsync).not.toHaveBeenCalled();
    expect(ctx.client.deleteEditAsync).toHaveBeenCalledTimes(1);
  });
});
