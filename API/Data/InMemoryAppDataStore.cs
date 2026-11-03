// Storage abstraction and its current implementation. This file performs no SQL or disk I/O.
// Services use IAppDataStore; Program.cs chooses InMemoryAppDataStore as the implementation.
using API.Models;

namespace API.Data;

// Callbacks are synchronous units of work. Entity references must never escape them.
public interface IAppDataStore
{
    // Accept a function that receives a data session and returns a result, usually a response DTO.
    TResult Execute<TResult>(Func<IDataSession, TResult> operation);
    void Execute(Action<IDataSession> operation);
}

// The session exposes typed collection access, ID lookup, insertion, and removal for internal entities.
public interface IDataSession
{
    IEnumerable<T> All<T>()
        where T : Entity;
    T? Find<T>(Guid id)
        where T : Entity;
    void Add<T>(T entity)
        where T : Entity;
    void Remove<T>(T entity)
        where T : Entity;
}

public sealed class InMemoryAppDataStore : IAppDataStore
{
    // Every Execute call locks this same object, serializing operations within this API process.
    private readonly object gate = new();
    private readonly Session session = new();

    // Seed only the amenity catalog; customers, hosts, rentals, and bookings start empty.
    public InMemoryAppDataStore()
    {
        foreach (var name in new[] { "Wi-Fi", "Linens", "AC", "Washer", "Dryer" })
            session.Add(new Amenity { Name = name });
    }

    // Invoke the supplied callback with our session while holding the lock.
    // This provides mutual exclusion, not rollback: earlier mutations remain if a callback throws.
    public TResult Execute<TResult>(Func<IDataSession, TResult> operation)
    {
        lock (gate)
            return operation(session);
    }

    public void Execute(Action<IDataSession> operation)
    {
        lock (gate)
            operation(session);
    }

    private sealed class Session : IDataSession
    {
        // Outer dictionary: entity type (Host, Rental, etc.). Inner dictionary: GUID to stored entity.
        private readonly Dictionary<Type, Dictionary<Guid, Entity>> tables = new();

        // Find the collection for T, creating an empty dictionary the first time that type is requested.
        private Dictionary<Guid, Entity> Table<T>()
            where T : Entity
        {
            if (!tables.TryGetValue(typeof(T), out var table))
                tables[typeof(T)] = table = new();
            return table;
        }

        // Return the values in the requested collection as objects of type T; services filter them with LINQ.
        public IEnumerable<T> All<T>()
            where T : Entity => Table<T>().Values.Cast<T>();

        // The actual ID lookup: return the stored object, or null when its GUID is absent.
        public T? Find<T>(Guid id)
            where T : Entity => Table<T>().GetValueOrDefault(id) as T;

        // Insert using the entity's generated ID. Dictionary.Add rejects an already-used key.
        public void Add<T>(T entity)
            where T : Entity => Table<T>().Add(entity.Id, entity);

        // Remove the entry by ID; service logic decides when removal is permitted.
        public void Remove<T>(T entity)
            where T : Entity => Table<T>().Remove(entity.Id);
    }
}
