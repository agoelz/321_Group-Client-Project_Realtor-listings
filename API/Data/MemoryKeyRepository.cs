// In-memory XML repository used by ASP.NET Core data-protection key management.
// These are encryption/protection keys for authentication infrastructure, not application records.
using System.Xml.Linq;
using Microsoft.AspNetCore.DataProtection.Repositories;

namespace API.Data;

// ASP.NET Core's key-management hosted service must also stay memory-only.
public sealed class MemoryKeyRepository : IXmlRepository
{
    // Hold key XML in the current process; no file is written.
    private readonly List<XElement> elements = [];
    private readonly object gate = new();

    // Return copies under a lock so callers cannot mutate the stored XML elements.
    public IReadOnlyCollection<XElement> GetAllElements()
    {
        lock (gate)
            return elements.Select(e => new XElement(e)).ToArray();
    }

    // Store a copy under the same lock. friendlyName is required by the interface but unused here.
    public void StoreElement(XElement element, string friendlyName)
    {
        lock (gate)
            elements.Add(new XElement(element));
    }
}
