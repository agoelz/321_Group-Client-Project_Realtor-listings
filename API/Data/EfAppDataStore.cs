using System.Data;
using Microsoft.EntityFrameworkCore;
using MySql.Data.MySqlClient;
using API.Models;

namespace API.Data;

// MySQL-backed store. Each Execute call is one SERIALIZABLE transaction, so a check-then-insert
// (for example the booking availability check) stays atomic even across multiple API instances.
public sealed class EfAppDataStore(AppDbContext context) : IAppDataStore
{
    private const int MaxAttempts = 3;
    // Serializes work inside one process so concurrent requests here never deadlock each other.
    private static readonly SemaphoreSlim ProcessGate = new(1, 1);

    public TResult Execute<TResult>(Func<IDataSession, TResult> operation)
    {
        ProcessGate.Wait();
        try
        {
            for (var attempt = 1; ; attempt++)
            {
                using var transaction = context.Database.BeginTransaction(IsolationLevel.Serializable);
                try
                {
                    var result = operation(new Session(context));
                    context.SaveChanges();
                    transaction.Commit();
                    return result;
                }
                catch (Exception e) when (attempt < MaxAttempts && IsTransient(e))
                {
                    // Another API instance won the race; discard this attempt and re-run on fresh data.
                    transaction.Rollback();
                    context.ChangeTracker.Clear();
                }
                catch
                {
                    context.ChangeTracker.Clear();
                    throw;
                }
            }
        }
        finally
        {
            ProcessGate.Release();
        }
    }

    // 1213 = deadlock, 1205 = lock wait timeout.
    private static bool IsTransient(Exception? e)
    {
        for (; e is not null; e = e.InnerException)
            if (e is MySqlException { Number: 1213 or 1205 }) return true;
        return false;
    }

    private sealed class Session(AppDbContext context) : IDataSession
    {
        // Buffer tracked rows before service LINQ runs: predicates and mapping can query other
        // entities or save changes, and MySQL permits only one active reader per connection.
        public IEnumerable<T> All<T>() where T : Entity => context.Set<T>().ToList();
        public T? Find<T>(Guid id) where T : Entity => context.Set<T>().Find(id);
        // Changes are flushed immediately (still inside the transaction) so later queries in the
        // same operation see them, exactly as they would in the in-memory store.
        public void Add<T>(T entity) where T : Entity { context.Set<T>().Add(entity); context.SaveChanges(); }
        public void Remove<T>(T entity) where T : Entity { context.Set<T>().Remove(entity); context.SaveChanges(); }
        public void Replace<T>(T existing, T replacement) where T : Entity
        {
            context.Entry(existing).CurrentValues.SetValues(replacement);
            context.SaveChanges();
        }
    }
}
