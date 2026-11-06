using API.Models;

namespace API.Data;

// Callbacks are synchronous units of work. Entity references must never escape them.
public interface IAppDataStore
{
    TResult Execute<TResult>(Func<IDataSession, TResult> operation);
}
public interface IDataSession
{
    IEnumerable<T> All<T>() where T : Entity;
    T? Find<T>(Guid id) where T : Entity;
    void Add<T>(T entity) where T : Entity;
    void Remove<T>(T entity) where T : Entity;
    // Swaps in an updated copy of an entity with the same Id (an UPDATE, not a delete + insert).
    void Replace<T>(T existing, T replacement) where T : Entity;
}
public sealed class InMemoryAppDataStore : IAppDataStore
{
    private readonly object gate = new();
    private readonly Session session = new();
    public InMemoryAppDataStore()
    {
        foreach (var name in new[] { "Wi-Fi", "Linens", "AC", "Washer", "Dryer" })
            session.Add(new Amenity { Name = name });
    }
    public TResult Execute<TResult>(Func<IDataSession, TResult> operation)
    {
        lock (gate) return operation(session);
    }
    private sealed class Session : IDataSession
    {
        private readonly Dictionary<Type, Dictionary<Guid, Entity>> tables = new();
        private Dictionary<Guid, Entity> Table<T>() where T : Entity
        {
            if (!tables.TryGetValue(typeof(T), out var table)) tables[typeof(T)] = table = new();
            return table;
        }
        public IEnumerable<T> All<T>() where T : Entity => Table<T>().Values.Cast<T>();
        public T? Find<T>(Guid id) where T : Entity => Table<T>().GetValueOrDefault(id) as T;
        public void Add<T>(T entity) where T : Entity => Table<T>().Add(entity.Id, entity);
        public void Remove<T>(T entity) where T : Entity => Table<T>().Remove(entity.Id);
        public void Replace<T>(T existing, T replacement) where T : Entity
        {
            if (existing.Id != replacement.Id) throw new InvalidOperationException("Replace requires matching IDs.");
            Table<T>()[existing.Id] = replacement;
        }
    }
}
