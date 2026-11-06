using System.Xml.Linq;
using Microsoft.AspNetCore.DataProtection.Repositories;

namespace API.Data;

// ASP.NET Core's key-management hosted service must also stay memory-only.
public sealed class MemoryKeyRepository : IXmlRepository
{
    private readonly List<XElement> elements = [];
    private readonly object gate = new();
    public IReadOnlyCollection<XElement> GetAllElements()
    {
        lock (gate) return elements.Select(e => new XElement(e)).ToArray();
    }
    public void StoreElement(XElement element, string friendlyName)
    {
        lock (gate) elements.Add(new XElement(element));
    }
}
